import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'incoming-quality-inspection-form-template'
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

/**
 * Three genuinely different records for the same fictional supplier: a
 * conforming lot with a recorded sample quantity, a failed measurement put on
 * hold, and the retest that links back to the failure instead of rewriting it.
 */
const records = [
  {
    reference: 'QC-DEMO-118',
    recordType: 'ביקורת קבלה ראשונה לאצווה הזו',
    linked: null,
    lot: 'LOT-A-2201',
    received: '500',
    inspected: '20',
    measured: 'עובי נמדד 2.02 מ"מ בעשרים דגימות.',
    outcome: 'עובר - התוצאה עומדת בקריטריון',
    location: 'מדף קבלה 1',
    disposition: 'קבלה - החומר מאושר לשימוש',
    day: '10',
  },
  {
    reference: 'QC-DEMO-119',
    recordType: 'ביקורת קבלה ראשונה לאצווה הזו',
    linked: null,
    lot: 'LOT-B-2202',
    received: '480',
    inspected: '20',
    measured: 'עובי נמדד 2.11 מ"מ בשלוש דגימות מתוך עשרים.',
    outcome: 'נכשל - התוצאה אינה עומדת בקריטריון',
    location: 'אזור המתנה 3',
    disposition: 'עיכוב - החומר מוחזק עד בירור',
    day: '11',
  },
  {
    reference: 'QC-DEMO-120',
    recordType: 'בדיקה חוזרת לרשומה קודמת',
    linked: 'QC-DEMO-119',
    lot: 'LOT-B-2202',
    received: '480',
    inspected: '20',
    measured: 'עובי נמדד 2.03 מ"מ לאחר מיון אצל הספק.',
    outcome: 'עובר - התוצאה עומדת בקריטריון',
    location: 'מדף קבלה 1',
    disposition: 'קבלה - החומר מאושר לשימוש',
    day: '12',
  },
]

const CRITERION = 'עובי בטווח 2.00 עד 2.05 מ"מ לפי מפרט SPEC-77.'

async function fillInspection(page: Page, index: number) {
  const data = records[index]
  await hydrated(page)
  await input(page, 'incoming-inspection-reference').fill(data.reference)
  await choose(page, data.recordType)
  if (data.linked) await input(page, 'incoming-linked-record-reference').fill(data.linked)
  await pickDate(page, 'incoming-inspection-date', data.day)
  await input(page, 'incoming-inspector-name').fill('בודק פיקטיבי')
  await input(page, 'incoming-receipt-reference').fill('DN-77123')
  await input(page, 'incoming-supplier-name').fill('ספק בדיקה בע"מ')
  await input(page, 'incoming-item-name').fill('פרופיל אלומיניום')
  await input(page, 'incoming-lot-number').fill(data.lot)
  await input(page, 'incoming-quantity-unit').fill('יחידות')
  await input(page, 'incoming-received-quantity').fill(data.received)
  await input(page, 'incoming-inspected-quantity').fill(data.inspected)
  await input(page, 'incoming-specification-reference').fill('SPEC-77')
  await input(page, 'incoming-check-description').fill('מדידת עובי דופן בשלוש נקודות בכל דגימה.')
  await choose(page, 'מדידה בכלי מדידה')
  // The observed value and the documented criterion are entered separately.
  await input(page, 'incoming-measured-result').fill(data.measured)
  await input(page, 'incoming-acceptance-criterion').fill(CRITERION)
  await choose(page, 'מסמך מפרט פנימי')
  await choose(page, data.outcome)
  await input(page, 'incoming-material-location').fill(data.location)
  await choose(page, data.disposition)
  await input(page, 'incoming-disposition-authorized-by').fill('מנהל איכות פיקטיבי')
  if (index === 1) await input(page, 'incoming-discrepancy-notes').fill('חריגה של 0.06 מ"מ בשלוש דגימות.')
}

function expectInspectionDefaults(form) {
  expect(form.properties).toHaveLength(34)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(34)
  expect(form.properties.every(field => field.id.startsWith('incoming-'))).toBe(true)
  expect(form.properties.filter(field => field.required)).toHaveLength(21)
  const byId = id => form.properties.find(field => field.id === id)
  // Measurement and acceptance criterion stay two separate required fields.
  expect(byId('incoming-measured-result')).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId('incoming-acceptance-criterion')).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId('incoming-check-outcome').select.options.map(option => option.id))
    .toEqual(['pass', 'fail', 'not-assessed'])
  expect(byId('incoming-disposition').select.options.map(option => option.id))
    .toEqual(['accept', 'hold-pending-review', 'reject-pending-authorized-review'])
  expect(byId('incoming-record-type').select.options.map(option => option.id))
    .toEqual(['initial-inspection', 'retest'])
  for (const id of ['incoming-received-quantity', 'incoming-inspected-quantity', 'incoming-nonconforming-quantity']) {
    expect(byId(id)).toMatchObject({ type: 'number', min_value: 0 })
  }
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(byId('incoming-inspector-signature')).toMatchObject({ type: 'signature', required: false })
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the inspection record and captures a conforming lot, a failure on hold and a linked retest', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(34)
  expect(source.types).toEqual(['inspection_forms', 'report_forms'])
  expect(source.industries).toEqual(['manufacturing_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('ביקורת קבלה, לא קליטת מלאי')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס ביקורת קבלה | תבנית בדיקת איכות לחומר נכנס - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('קריטריון הקבלה')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(3)
  expect(html).toContain('href="/templates/types/inspection_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of ['warehouse-inventory-check-in-form-template', 'purchase-order-form-template', 'equipment-maintenance-service-log-form-template']) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס ביקורת קבלה/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /ביקורת קבלה/)
  await dismissOverlays(page)
  await expect(page.locator('#incoming-measured-result')).toBeVisible({ timeout: 60_000 })
  await input(page, 'incoming-inspector-name').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'incoming-inspector-email')).toBeFocused()
  await fillInspection(page, 0)
  await page.getByRole('button', { name: 'שמירת רשומת הביקורת', exact: true }).click()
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
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
  await dismissOverlays(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectInspectionDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectInspectionDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible({ timeout: 30_000 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const client = await context.newPage()
  for (const index of [0, 1, 2]) {
    if (index === 1) await client.setViewportSize({ width: 390, height: 844 })
    if (index === 2) await client.setViewportSize({ width: 1280, height: 900 })
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every record starts blank: a retest is a new record, never an edit of the failure.
    for (const id of ['incoming-inspection-reference', 'incoming-measured-result', 'incoming-inspected-quantity']) {
      await expect(input(client, id)).toHaveValue('')
    }
    await fillInspection(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('incoming-inspection-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת רשומת הביקורת', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe a stored record, never a released lot.
    await expect(client.getByText('רשומת הביקורת נשמרה', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה שחרור מלאי', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative inspected quantity is rejected by the actual API, not just the UI.
      const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'incoming-inspected-quantity': -1 },
      })
      expect(negative.status()).toBe(422)
      expect((await negative.json()).errors).toHaveProperty('incoming-inspected-quantity')
      // Zero inspected units is a legitimate record when nothing could be sampled.
      // Give it its own reference so it cannot be confused with a UI submission.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'incoming-inspection-reference': 'QC-DEMO-000', 'incoming-inspected-quantity': 0 },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'incoming-inspector-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including both uploads and the signature, are never forced.
      for (const id of ['incoming-inspector-signature', 'incoming-evidence-photo', 'incoming-supplier-document', 'incoming-linked-record-reference', 'incoming-sampling-basis', 'incoming-nonconforming-quantity']) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(4)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(4)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  const rows = csv.split('\n')
  // Match on the reference column itself, not anywhere in the row: the retest
  // legitimately carries the failed record's reference in its link column.
  const rowsFor = (reference: string) => rows.filter(row => row.split(',')[1] === reference)
  // Each reference must identify exactly one exported record, otherwise the
  // per-row assertions below could silently read a different submission.
  for (const reference of ['QC-DEMO-118', 'QC-DEMO-119', 'QC-DEMO-120', 'QC-DEMO-000']) {
    expect(rowsFor(reference)).toHaveLength(1)
  }
  const passed = rowsFor('QC-DEMO-118')[0]
  const failed = rowsFor('QC-DEMO-119')[0]
  const retest = rowsFor('QC-DEMO-120')[0]

  // The failed lot is exported as failed and held; nothing rewrote it into an
  // acceptance once the retest passed.
  expect(failed).toContain('נכשל - התוצאה אינה עומדת בקריטריון')
  expect(failed).toContain('עיכוב - החומר מוחזק עד בירור')
  expect(failed).toContain('2.11')
  expect(failed).not.toContain('קבלה - החומר מאושר לשימוש')
  expect(passed).toContain('עובר - התוצאה עומדת בקריטריון')
  expect(passed).toContain('קבלה - החומר מאושר לשימוש')

  // The retest is a separate record that points back at the failure.
  expect(retest).toContain('בדיקה חוזרת לרשומה קודמת')
  expect(retest).toContain('QC-DEMO-119')
  expect(passed).not.toContain('בדיקה חוזרת לרשומה קודמת')

  // The observed value and the acceptance criterion are both exported, and the
  // criterion is identical across records that measured different results.
  for (const row of [passed, failed, retest]) expect(row).toContain('SPEC-77')
  expect(passed).toContain('2.02')
  expect(retest).toContain('2.03')
  await test.info().attach('incoming-inspection-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration and welcome preserve the selected inspection template through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`inspection-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בודק איכות פיקטיבי')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${slug}`))
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
  await dismissOverlays(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  await page.keyboard.press(await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s'))
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectInspectionDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
