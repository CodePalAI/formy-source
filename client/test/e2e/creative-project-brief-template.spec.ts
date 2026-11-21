import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'creative-project-brief-form-template'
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

// Minimal RFC 4180 reader. The export quotes every header and value, and real
// answers contain commas, so splitting on "," would silently shift columns and
// make the per-column assertions below read the wrong field.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character !== '"') cell += character
      else if (text[index + 1] === '"') { cell += '"'; index += 1 }
      else quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === ',') { row.push(cell); cell = '' }
    else if (character === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (character !== '\r') cell += character
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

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

async function chooseFromDropdown(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

// The multi-select keeps its list open between picks, so every value is chosen
// before the dropdown is dismissed.
async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
}

/**
 * The two independent synthetic cases the ticket requires. They are opposites on
 * purpose: an external campaign brief where the brand assets exist and are
 * supplied by link and the scope was already agreed, and an internal request
 * with no copy, no known assets, unchecked rights and undecided dimensions that
 * must be clarified before production. A brief that cannot tell these apart
 * sends the second one straight into design on guesses.
 */
const briefs = [
  {
    reference: 'CRB-DEMO-301',
    requestType: 'בקשה מלקוח חיצוני',
    approverStatus: 'יש בעל/ת החלטה אחר/ת ושמו/ה ידוע',
    approverName: 'מנהלת מותג בדיונית',
    objective: 'להשיק סדרת טיפוח חדשה ולהביא הרשמות לרשימת המתנה לפני ההשקה בחנויות.',
    audience: 'נשים 25-40 שקונות טיפוח אונליין, מכירות את המותג מאינסטגרם ורגישות למחיר מבצע.',
    audienceMaturity: 'הקהל מוגדר ומבוסס על נתונים או מחקר',
    message: 'הסדרה החדשה מתאימה לעור רגיש בלי לוותר על תוצאה.',
    deliverables: ['פוסטים לרשתות חברתיות', 'סטוריז או פורמט אנכי', 'באנרים לקמפיין מדיה'],
    quantity: '12',
    channels: ['פייסבוק ואינסטגרם', 'רשת המדיה של גוגל'],
    formatStatus: 'המידות והפורמטים סופיים ומפורטים למטה',
    formatDetails: '1080x1080, 1080x1920, 300x250, 728x90.',
    copyStatus: 'קופי סופי ומאושר קיים',
    assetsStatus: 'הנכסים קיימים ומקושרים בבריף',
    brandLink: 'https://example.test/brand-assets',
    rights: 'למזמין יש אישור שימוש בכל החומרים שסופקו',
    deadlineStatus: 'מועד מחייב שנקבע מראש',
    day: '18' as string | null,
    scopeStatus: 'ההיקף סוכם והבריף הוא ההשלמה שלו',
    agreedNotes: 'סוכם בשיחה: שלושה סבבי תיקונים, אספקה בשני שלבים.',
    budget: '15,000 עד 40,000 שקלים',
    openQuestions: null as string | null,
  },
  {
    reference: 'CRB-DEMO-302',
    requestType: 'בקשה פנימית בארגון',
    approverStatus: 'טרם נקבע מי מאשר/ת',
    approverName: null as string | null,
    objective: 'להסביר למבקרים בכנס מה החברה עושה ולאסוף פניות בדוכן.',
    audience: 'מבקרי כנס מקצועי, רובם אנשי רכש שלא מכירים אותנו.',
    audienceMaturity: 'יש הנחת עבודה שטרם נבדקה',
    message: 'אנחנו חוסכים לצוותי הרכש זמן בתהליכי אישור.',
    deliverables: ['מצגת או מסמך מעוצב', 'חומר מודפס'],
    quantity: null as string | null,
    channels: ['תצוגה באירוע או בכנס', 'שימוש פנימי בארגון'],
    formatStatus: 'המידות והפורמטים עדיין לא נקבעו',
    formatDetails: null as string | null,
    copyStatus: 'הקופי עדיין לא נכתב',
    assetsStatus: 'לא ידוע אילו נכסים קיימים',
    brandLink: null as string | null,
    rights: 'זכויות השימוש טרם נבדקו',
    deadlineStatus: 'המועד עדיין לא נקבע',
    day: null as string | null,
    scopeStatus: 'בקשה בלבד - טרם סוכם דבר',
    agreedNotes: null as string | null,
    budget: 'התקציב טרם נקבע',
    openQuestions: 'לא ידוע כמה עותקים מדפיסים ומי כותב את הטקסט.',
  },
]

async function fillBrief(page: Page, index: number) {
  const data = briefs[index]
  await hydrated(page)
  await input(page, 'creative-brief-reference').fill(data.reference)
  await input(page, 'creative-project-name').fill(`פרויקט בדיוני ${data.reference}`)
  await input(page, 'creative-requesting-org').fill('מותג בדיוני בע"מ')
  await choose(page, data.requestType)
  await input(page, 'creative-requester-name').fill('מבקש/ת בדיוני/ת')
  await input(page, 'creative-requester-email').fill(`brief-${data.reference.toLowerCase()}@example.test`)
  // Who approves is required; whether that person is known is a separate answer,
  // and the name stays optional so "not decided yet" is actually usable.
  await choose(page, data.approverStatus)
  if (data.approverName) await input(page, 'creative-approver-name').fill(data.approverName)
  await input(page, 'creative-business-objective').fill(data.objective)
  await input(page, 'creative-audience-primary').fill(data.audience)
  await choose(page, data.audienceMaturity)
  await input(page, 'creative-core-message').fill(data.message)
  await chooseMany(page, 'creative-deliverables', data.deliverables)
  if (data.quantity) await input(page, 'creative-deliverable-quantity').fill(data.quantity)
  await chooseMany(page, 'creative-channels', data.channels)
  await choose(page, data.formatStatus)
  if (data.formatDetails) await input(page, 'creative-format-details').fill(data.formatDetails)
  await choose(page, data.copyStatus)
  await choose(page, data.assetsStatus)
  if (data.brandLink) await input(page, 'creative-brand-guidelines-link').fill(data.brandLink)
  await choose(page, data.rights)
  await choose(page, data.deadlineStatus)
  if (data.day) await pickDate(page, 'creative-target-date', data.day)
  // What was already agreed is entered separately from what is being requested.
  await choose(page, data.scopeStatus)
  if (data.agreedNotes) await input(page, 'creative-agreed-scope-notes').fill(data.agreedNotes)
  await chooseFromDropdown(page, 'creative-budget-range', data.budget)
  if (data.openQuestions) await input(page, 'creative-open-questions').fill(data.openQuestions)
}

function expectBriefDefaults(form) {
  expect(form.properties).toHaveLength(43)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(43)
  expect(form.properties.every(field => field.id.startsWith('creative-'))).toBe(true)
  expect(form.properties.filter(field => field.required)).toHaveLength(19)
  const byId = id => form.properties.find(field => field.id === id)
  // The four things a designer must be able to read off the saved record.
  for (const id of ['creative-audience-primary', 'creative-core-message', 'creative-deliverables', 'creative-approver-status']) {
    expect(byId(id).required).toBe(true)
  }
  // An agreed scope and a requested deliverable list stay separate decisions.
  expect(byId('creative-scope-agreement-status')).toMatchObject({ type: 'select', required: true })
  expect(byId('creative-scope-agreement-status').select.options.map(option => option.id)).toEqual([
    'scope-request-only', 'scope-partially-agreed', 'scope-agreed-pending-brief',
  ])
  expect(byId('creative-deliverables')).toMatchObject({ type: 'multi_select', required: true })
  expect(byId('creative-agreed-scope-notes').required).toBe(false)
  // Unknown stays recordable, so the dependent detail fields are optional.
  expect(byId('creative-rights-declaration').select.options.map(option => option.id)).toContain('rights-not-checked')
  expect(byId('creative-format-status').select.options.map(option => option.id)).toContain('format-unknown')
  expect(byId('creative-target-date')).toMatchObject({ type: 'date', required: false })
  expect(byId('creative-approver-name').required).toBe(false)
  expect(byId('creative-format-details').required).toBe(false)
  expect(byId('creative-deliverable-quantity')).toMatchObject({ type: 'number', min_value: 0 })
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(byId('creative-brief-confirmation')).toMatchObject({ type: 'signature', required: false })
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the creative brief and captures an agreed campaign and an unresolved internal request', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(43)
  expect(source.types).toEqual(['content_forms', 'questionnaire_templates'])
  expect(source.industries).toEqual(['marketing_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מטרה, קהל, מסר ותוצרים לפני שמתחילים לעצב')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('בריף פרויקט קריאייטיב | תבנית בריף לעיצוב ושיווק - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('קהל')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(5)
  expect(html).toContain('href="/templates/types/content_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'client-inquiry-service-request-form-template',
    'sales-lead-capture-form-template',
    'customer-onboarding-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/בריף פרויקט קריאייטיב/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /קריאייטיב/)
  await dismissOverlays(page)
  await expect(page.locator('#creative-core-message')).toBeVisible({ timeout: 60_000 })
  await input(page, 'creative-project-name').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'creative-requesting-org')).toBeFocused()
  await fillBrief(page, 0)
  await page.getByRole('button', { name: 'שליחת הבריף', exact: true }).click()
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
  expectBriefDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectBriefDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible({ timeout: 30_000 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const client = await context.newPage()
  for (const index of [0, 1]) {
    if (index === 1) await client.setViewportSize({ width: 390, height: 844 })
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every brief starts blank: a second project is a new record, never an edit.
    for (const id of ['creative-brief-reference', 'creative-core-message', 'creative-deliverable-quantity']) {
      await expect(input(client, id)).toHaveValue('')
    }
    await fillBrief(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('creative-brief-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שליחת הבריף', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe a stored brief, never an agreed scope.
    await expect(client.getByText('הבריף נשמר', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה הצעת מחיר', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה אישור כיוון עיצובי', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative deliverable count is rejected by the actual API, not just the UI.
      const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'creative-deliverable-quantity': -1 },
      })
      expect(negative.status()).toBe(422)
      expect((await negative.json()).errors).toHaveProperty('creative-deliverable-quantity')
      // Zero is a legitimate answer for a brief whose quantity is not yet known.
      // Give it its own reference so it cannot be confused with a UI submission.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'creative-brief-reference': 'CRB-DEMO-000', 'creative-deliverable-quantity': 0 },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'creative-requester-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the upload, the signature and every detail
      // field that depends on an unresolved answer, are never forced.
      for (const id of [
        'creative-brief-confirmation', 'creative-assets-upload', 'creative-target-date',
        'creative-approver-name', 'creative-approver-email', 'creative-format-details',
        'creative-brand-guidelines-link', 'creative-agreed-scope-notes', 'creative-budget-range',
      ]) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(3)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(3)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  // Values legitimately contain commas (objectives and formats are free text)
  // and headers are quoted, so the export is parsed properly rather than split.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the reference column itself rather than anywhere in the row, so a
  // reference quoted inside free-text notes can never select the wrong record.
  const referenceColumn = header.indexOf('מזהה הבריף')
  expect(referenceColumn).toBeGreaterThanOrEqual(0)
  const rowsFor = (reference: string) => table.slice(1).filter(row => row[referenceColumn] === reference)
  for (const reference of ['CRB-DEMO-301', 'CRB-DEMO-302', 'CRB-DEMO-000']) {
    expect(rowsFor(reference)).toHaveLength(1)
  }
  const campaign = rowsFor('CRB-DEMO-301')[0].join(' | ')
  const internal = rowsFor('CRB-DEMO-302')[0].join(' | ')

  // The agreed campaign exports as agreed, with its assets linked and its rights
  // declared, and its dimensions preserved exactly as stated.
  expect(campaign).toContain('ההיקף סוכם והבריף הוא ההשלמה שלו')
  expect(campaign).toContain('הנכסים קיימים ומקושרים בבריף')
  expect(campaign).toContain('למזמין יש אישור שימוש בכל החומרים שסופקו')
  expect(campaign).toContain('1080x1080, 1080x1920, 300x250, 728x90.')
  expect(campaign).not.toContain('בקשה בלבד - טרם סוכם דבר')

  // The internal request exports its unresolved answers as unresolved. Nothing
  // invented a deadline, a format, a copy status or a rights clearance for it.
  expect(internal).toContain('בקשה בלבד - טרם סוכם דבר')
  expect(internal).toContain('המידות והפורמטים עדיין לא נקבעו')
  expect(internal).toContain('הקופי עדיין לא נכתב')
  expect(internal).toContain('לא ידוע אילו נכסים קיימים')
  expect(internal).toContain('זכויות השימוש טרם נבדקו')
  expect(internal).toContain('טרם נקבע מי מאשר/ת')
  expect(internal).not.toContain('למזמין יש אישור שימוש בכל החומרים שסופקו')

  // Requested deliverables and the agreed-scope status are exported as distinct
  // columns, so an ask is never read back as committed work.
  const deliverablesColumn = header.indexOf('תוצרים מבוקשים')
  const scopeColumn = header.indexOf('מה כבר סוכם מול הצוות הקריאייטיבי')
  const rightsColumn = header.indexOf('הצהרת זכויות שימוש בחומרים שסופקו')
  expect(deliverablesColumn).toBeGreaterThanOrEqual(0)
  expect(scopeColumn).toBeGreaterThanOrEqual(0)
  expect(rightsColumn).toBeGreaterThanOrEqual(0)
  expect(deliverablesColumn).not.toBe(scopeColumn)
  const internalRow = rowsFor('CRB-DEMO-302')[0]
  const campaignRow = rowsFor('CRB-DEMO-301')[0]
  // The internal request asks for print work while nothing at all is agreed.
  expect(internalRow[deliverablesColumn]).toContain('חומר מודפס')
  expect(internalRow[scopeColumn]).toBe('בקשה בלבד - טרם סוכם דבר')
  expect(internalRow[rightsColumn]).toBe('זכויות השימוש טרם נבדקו')
  // The campaign asks for social work and has an agreed scope; the two columns
  // must not bleed into each other.
  expect(campaignRow[deliverablesColumn]).toContain('פוסטים לרשתות חברתיות')
  expect(campaignRow[deliverablesColumn]).not.toContain('חומר מודפס')
  expect(campaignRow[scopeColumn]).toBe('ההיקף סוכם והבריף הוא ההשלמה שלו')
  // Optional detail left blank stays blank rather than being filled in for us.
  expect(internalRow[header.indexOf('פירוט מידות, אורכים ופורמטים')]).toBe('')
  expect(internalRow[header.indexOf('שם בעל/ת ההחלטה')]).toBe('')
  await test.info().attach('creative-brief-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration and welcome preserve the selected brief through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`creative-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מנהלת סטודיו בדיונית')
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
  expectBriefDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
